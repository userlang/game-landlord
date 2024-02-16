package server.event;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import jdk.nashorn.internal.parser.JSONParser;
import poker.entity.ClientSide;
import poker.entity.Poker;
import poker.entity.Room;
import poker.enums.ClientEventCode;
import poker.enums.ServerEventCode;
import poker.helper.PokerHelper;
import server.ServerContext;
import server.common.ChannelUtils;
import server.common.JsonUtils;
import sun.jvm.hotspot.debugger.ReadResult;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

//抢地主事件
public class ServerEventListener_CODE_GAME_LANDLORD_ELECT implements  ServerEventListener{

    @Override
    public void call(ClientSide client, String data) {

        //根据客户端获取房间号

        Room room = ServerContext.getRoomId(client.getRoomId());
        if(room==null){
            return;
        }
         Map<String,Object> map = JsonUtils.fromJson(data, Map.class);
        int highestScore =(int)Double.parseDouble(map.get("highestScore")+"");
        client.setShoutScore(highestScore);

        if(highestScore!=0&&client.getPre().getShoutScore()!=-1&&highestScore<=client.getPre().getShoutScore()){
            //分数过于小
            ChannelUtils.pushToClient(client.getChannel(),ClientEventCode.SCORE_SMALL,null);
            return;
        }

         if(highestScore==3){
             //如果是三分执行赋予地主逻辑
             room.setBaseScore(highestScore);
             confirmLandlord(client,room);
             return;
         }

         //如果下家是发起家 那么本次就得给个了结了。
         if(client.getNext().getId()==room.getFirstSellClient()){
             if(highestScore==0){
                 //如果分等于0 重新再来选地主吧
                 for (ClientSide clientSide:room.getClientSideList()){
                     if(clientSide.getRole()==1){//如果角色是玩家
                         ChannelUtils.pushToClient(clientSide.getChannel(),ClientEventCode.CODE_GAME_LANDLORD_CYCLE,null);
                     }
                 }
                 //没人叫地主重新开始
                 ServerEventListener.get(ServerEventCode.CODE_GAME_STARTING).call(client,null);

             }else {
                 //如果当前客户端 叫了1、2分之间
                 room.setBaseScore(highestScore);
                 confirmLandlord(client,room);
                 return;


             }

         }

         //获取下一个客户端然后赋予当前需要处理的客户端
         ClientSide next = client.getNext();
         room.setCurrentSellClient(next.getId());

         String result="";
        if (highestScore != 0) {
            HashMap<Object, Object> result1 = new HashMap<>();
            result1.put("roomId", room.getId());
            result1.put("roomOwner", room.getRoomOwner());
            result1.put("roomClientCount", room.getClientSideList().size());
            result1 .put("preClientNickname", client.getNickname());
            result1 .put("preClientId", client.getId());
            result1 .put("nextClientNickname", next.getNickname());
            result1 .put("nextClientId", next.getId());
            result1 .put("highestScore", highestScore);
            result1 .put("currentLandlordId", (Integer)map.get("currentLandlordId"));
            result= result1 .toString();
        } else {

            HashMap<String, Object> result1 = new HashMap<>();
            result1.put("roomId", room.getId());
            result1.put("roomOwner", room.getRoomOwner());
            result1.put("roomClientCount", room.getClientSideList().size());
            result1 .put("preClientNickname", client.getNickname());
            result1 .put("nextClientNickname", next.getNickname());
            result1 .put("nextClientId", next.getId());
            result1 .put("highestScore", highestScore);
            result= result1 .toString();
        }
        for (ClientSide clientSide: room.getClientSideList()){
            if(clientSide.getRole()==1){//如果是玩家
                ChannelUtils.pushToClient(clientSide.getChannel(),ClientEventCode.CODE_GAME_LANDLORD_ELECT,result);
                continue;
            }

        }



    }
    public void confirmLandlord(ClientSide clientSide, Room room){
        //把属于地主的三张牌赋予当前客户端
        clientSide.getPokers().addAll(room.getLandlordPokers());
        PokerHelper.sort(clientSide.getPokers());//给地主牌做排序
        //把当前客户端赋予房间的地主标识
        room.setLandlordId(clientSide.getId());

        //因为是地主嘛，把地主的客户端也赋予上次出牌的客户端
        room.setLastSellClient(clientSide.getId());
        room.setCurrentSellClient(clientSide.getId());//把当前客户端赋予当前客户端
        //把当前客户端设置为地主
        clientSide.setType(1);//1地主 2农民
        //遍历所有客户端对象
        for ( ClientSide client:room.getClientSideList()){
            //通知每一个客户端| 农民| 地主
            Map<String,String > req=new HashMap();
            req.put("\"roomId\"","\""+room.getId()+"\"");

//            req.put("roomClientCount",room.getClientSideList().size()+"");
//
//            req.put("mainId",clientSide.getId()+"");//地主客户端id
//            req.put("baseScore",room.getBaseScore()+"");//分数

            List<Poker> landlordPokers = room.getLandlordPokers();
            String s = JsonUtils.toJson(landlordPokers);
            req.put("\"dipaiPokers\"",s);//地主客户端id

            client.resetRound();//重置回合次数
            client.clearShoutScore();//重置喊分数
            if(clientSide.getId()==client.getId()){
                String s1 = JsonUtils.toJson(clientSide.getPokers());
                //如果是地主
                req.put("\"pokers\"",s1);//扑克牌

                req.put("\"main_postion\"","\"this\"");
            }else {
                if(client.getPre().getId()==clientSide.getId()){
                    req.put("\"main_postion\"","\"left\"");

                }else if(client.getNext().getId()==clientSide.getId()){
                    req.put("\"main_postion\"","\"right\"");
                }


            }


            if(client.getRole()==1){//玩家
                //通知地主已经选择成功

                ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_GAME_LANDLORD_CONFIRM,req.toString());
                continue;
            }
        }
    }
}
