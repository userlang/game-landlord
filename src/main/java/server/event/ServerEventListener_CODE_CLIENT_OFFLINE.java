package server.event;

import poker.entity.ClientSide;
import poker.entity.Room;
import poker.enums.ClientEventCode;
import server.ServerContext;
import server.common.ChannelUtils;

import java.util.HashMap;
import java.util.LinkedList;
import java.util.Map;

//客户端离线
public class ServerEventListener_CODE_CLIENT_OFFLINE implements ServerEventListener{
    @Override
    public void call(ClientSide client, String data) {
        //客户端离线，踢出房间
         Room room = ServerContext.getRoomId(client.getRoomId());//获取到当前房间

        if(room==null){//如果房间是空的

            ServerContext.CLIENT_SIDE_MAP.remove(client.getId());
            return;
        }

        //如果是观战的也不管
        if (room.getWatcherList().contains(client)) {
            return;
        }
        //组装数据
        Map<String,Object> req=new HashMap<>();
        req.put("roomId", room.getId());
        req.put("exitClientId", client.getId());
        req.put("exitClientNickname", client.getNickname());

        for ( ClientSide clientItem :room.getClientSideList()){
            if(clientItem.getRole()!=1){//客户端解决 不等于玩家
                continue;
            }
            if(clientItem.getId()!=client.getId()){
                ChannelUtils.pushToClient(clientItem.getChannel(), ClientEventCode.CODE_CLIENT_EXIT,req.toString());
                client.init();
            }

        }
        //删除房间
        ServerContext.removeRoom(room.getId());


    }
}
