package server.event;

import poker.entity.ClientSide;
import poker.entity.Room;
import poker.enums.ClientEventCode;
import poker.enums.ServerEventCode;
import server.ServerContext;
import server.common.ChannelUtils;

import java.util.*;

//查询房间列表
public class ServerEventListener_CODE_ROOM_QUERY implements ServerEventListener{
    @Override
    public void call(ClientSide client, String data) {

        List<Map<String,Object>> roomList=new ArrayList<>();
        for(Map.Entry<Integer, Room> entry: ServerContext.getRoomMap().entrySet()){

             Room value = entry.getValue();
            Map h=new HashMap();
            h.put("roomId",value.getId());
            h.put("roomOwner",value.getRoomOwner());
            h.put("roomClientCount",value.getClientSideList().size());
            h.put("roomType",value.getRoomType());
            roomList.add(h);

        }
        ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_SHOW_ROOMS,roomList.toString());



    }
}
