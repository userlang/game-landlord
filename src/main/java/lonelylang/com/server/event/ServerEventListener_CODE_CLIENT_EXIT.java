package lonelylang.com.server.event;

import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.entity.Room;
import lonelylang.com.poker.enums.ClientEventCode;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.ChannelUtils;

import java.util.HashMap;
import java.util.LinkedList;
import java.util.Map;

//客户端退出房间
public class ServerEventListener_CODE_CLIENT_EXIT implements ServerEventListener{

    private static final Object locked = new Object();
    @Override
    public void call(ClientSide client, String data) {

        synchronized (locked){
             Room room = ServerContext.getRoomId(client.getRoomId());
             if(room==null){
                 return;
             }
            Map<String,Object> req=new HashMap<>();
            req.put("roomId", room.getId());
            req.put("exitClientId", client.getId());
            req.put("exitClientNickname", client.getNickname());
            //遍历客户端列表  通知客户端退出了
             LinkedList<ClientSide> clientSideList = room.getClientSideList();
            for (ClientSide item: clientSideList ) {
                if(item.getRole()==1){//如果客户端角色是玩家
                    ChannelUtils.pushToClient(item.getChannel(), ClientEventCode.CODE_CLIENT_EXIT,req.toString());
                    client.init();
                }
            }
            ServerContext.removeRoom(room.getId());
        }

    }
}
